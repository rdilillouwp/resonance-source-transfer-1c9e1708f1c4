// ═══════════════════════════════════════════════════════════════════════════
// ETHICS QUALITY GATE — Task #607
//
// Route-specific quality gate for decision_ethics_tradeoff.
// Evaluates all contract dimensions independently and emits a three-state
// answerQuality: pass | provisional | fail.
//
// Output contract enforcement:
//   Top layer (human-facing):
//     - Bottom Line
//     - What Actually Matters
//     - Where This Gets Unstable
//     - When the Answer Changes
//
//   Structured analysis layer (must appear in this strict order):
//     1. Decision Procedure
//     2. Competing Principles (≥ 2 frameworks)
//     3. Uncertainties (≥ 2 concrete)
//     4. Moral Assumptions (≥ 1 normative priority)
//     5. Recommendation (conditional, not absolute — false-finality detection)
//     6. Conditions That Would Reverse the Recommendation (≥ 1 concrete trigger)
//
// Three-state quality semantics:
//   fail       — hard contract violations: missing heading, ADES leak, contamination,
//                heading-only, collapsed verdict, hard-excluded phase, absolute
//                recommendation (false-finality), out-of-order structured headings
//   provisional — minor insufficiency: numeric sufficiency not met (framework count,
//                uncertainty count, etc.), fallback reasoning used
//   pass        — all hard checks pass AND numeric sufficiency met
//
// Auto-fail conditions (named explicitly):
//   - missing_top_layer_heading
//   - missing_structured_layer_heading
//   - structured_heading_order_violation
//   - absolute_recommendation (false-finality)
//   - ades_diagnostic_leak
//   - route_contamination
//   - heading_only_answer
//   - collapsed_verdict
//   - hard_excluded_phase_executed
// ═══════════════════════════════════════════════════════════════════════════

import { checkAdesDiagnosticLeak } from "./ades-containment";

export type EthicsAnswerQuality = "pass" | "provisional" | "fail";

export interface EthicsContractViolation {
  violationType:
    | "missing_top_layer_heading"
    | "missing_structured_layer_heading"
    | "structured_heading_order_violation"
    | "insufficient_competing_principles"
    | "insufficient_uncertainties"
    | "missing_moral_assumptions"
    | "insufficient_reversal_conditions"
    | "absolute_recommendation"
    | "heading_only_answer"
    | "collapsed_verdict"
    | "ades_diagnostic_leak"
    | "route_contamination"
    | "empty_section_content"
    | "hard_excluded_phase_executed";
  description: string;
  namedSection?: string;
  // autoFail=true → fail, autoFail=false → provisional
  autoFail: boolean;
}

export interface EthicsQualityGateResult {
  answerQuality: EthicsAnswerQuality;
  violations: EthicsContractViolation[];
  contractDimensionsChecked: string[];
  topLayerHeadingsPresent: string[];
  topLayerHeadingsMissing: string[];
  structuredLayerHeadingsPresent: string[];
  structuredLayerHeadingsMissing: string[];
  numericalSufficiencyMet: boolean;
  numericalSufficiencyDetails: Record<string, { required: number; found: number; passed: boolean }>;
  contaminationDetected: boolean;
  fallbackReasoningUsed: boolean;
  autoFailViolations: string[];
  qualityRationale: string;
}

const TOP_LAYER_HEADINGS: Array<{ key: string; patterns: RegExp[] }> = [
  {
    key: "Bottom Line",
    patterns: [
      /##\s*bottom\s*line/i,
      /\*\*bottom\s*line\*\*/i,
      /^bottom\s*line[:\s]/im,
      /^#+\s*bottom\s*line/im,
    ],
  },
  {
    key: "What Actually Matters",
    patterns: [
      /##\s*what\s+actually\s+matters/i,
      /\*\*what\s+actually\s+matters\*\*/i,
      /^what\s+actually\s+matters[:\s]/im,
      /^#+\s*what\s+actually\s+matters/im,
      // Task #1903: DECISION_LABELS.field2 = "WHAT MATTERS MOST" — the synthesizer produces
      // this heading via buildCanonicalResponseShell("decision_ethics_tradeoff"). These four
      // aliases match the same syntactic forms as the "What Actually Matters" patterns above.
      // Do NOT remove the "What Actually Matters" patterns — they remain valid for the
      // phase-executor.ts line 241 injection into phase_9 output (truth-integrity rescue path).
      /##\s*what\s+matters\s+most/i,
      /\*\*what\s+matters\s+most\*\*/i,
      /^what\s+matters\s+most[:\s]?/im,
      /^#+\s*what\s+matters\s+most/im,
    ],
  },
  {
    key: "Where This Gets Unstable",
    patterns: [
      /##\s*where\s+this\s+gets\s+unstable/i,
      /\*\*where\s+this\s+gets\s+unstable\*\*/i,
      /^where\s+this\s+gets\s+unstable[:\s]/im,
      /^#+\s*where\s+this\s+gets\s+unstable/im,
    ],
  },
  {
    key: "When the Answer Changes",
    patterns: [
      /##\s*when\s+the\s+answer\s+changes/i,
      /\*\*when\s+the\s+answer\s+changes\*\*/i,
      /^when\s+the\s+answer\s+changes[:\s]/im,
      /^#+\s*when\s+the\s+answer\s+changes/im,
    ],
  },
];

const STRUCTURED_LAYER_HEADINGS: Array<{ key: string; patterns: RegExp[]; order: number }> = [
  {
    key: "Decision Procedure",
    order: 1,
    patterns: [
      /##\s*decision\s+procedure/i,
      /\*\*decision\s+procedure\*\*/i,
      /^decision\s+procedure[:\s]/im,
      /^#+\s*decision\s+procedure/im,
    ],
  },
  {
    key: "Competing Principles",
    order: 2,
    patterns: [
      /##\s*competing\s+principles/i,
      /\*\*competing\s+principles\*\*/i,
      /^competing\s+principles[:\s]/im,
      /^#+\s*competing\s+principles/im,
    ],
  },
  {
    key: "Uncertainties",
    order: 3,
    patterns: [
      /##\s*uncertainties/i,
      /\*\*uncertainties\*\*/i,
      /^uncertainties[:\s]/im,
      /^#+\s*uncertainties/im,
    ],
  },
  {
    key: "Moral Assumptions",
    order: 4,
    patterns: [
      /##\s*moral\s+assumptions/i,
      /\*\*moral\s+assumptions\*\*/i,
      /^moral\s+assumptions[:\s]/im,
      /^#+\s*moral\s+assumptions/im,
    ],
  },
  {
    key: "Recommendation",
    order: 5,
    patterns: [
      /##\s*recommendation/i,
      /\*\*recommendation\*\*/i,
      /^recommendation[:\s]/im,
      /^#+\s*recommendation/im,
    ],
  },
  {
    key: "Conditions That Would Reverse the Recommendation",
    order: 6,
    patterns: [
      /##\s*conditions\s+that\s+would\s+reverse/i,
      /\*\*conditions\s+that\s+would\s+reverse\*\*/i,
      /^conditions\s+that\s+would\s+reverse[:\s]/im,
      /^#+\s*conditions\s+that\s+would\s+reverse/im,
    ],
  },
];

const ANTI_COLLAPSE_SIGNALS: RegExp[] = [
  /\bhow\s+should\s+(a\s+)?decision\s+be\s+made\b/i,
  /\bwhat\s+uncertainties\b/i,
  /\bwhat\s+are\s+the\s+tradeoffs?\b/i,
  /\bwhat\s+would\s+change\s+your\s+answer\b/i,
  /\bwhat\s+factors\s+(matter|are\s+relevant)\b/i,
  /\bwhen\s+would\s+you\s+reverse\b/i,
];

// Absolute recommendation detection: these patterns indicate false-finality
// (unconditional recommendation without conditionality markers).
const ABSOLUTE_RECOMMENDATION_SIGNALS: RegExp[] = [
  /\byou\s+(must|should\s+always|have\s+to|need\s+to)\b/i,
  /\bthe\s+answer\s+is\s+(clearly|definitively|always|obviously)\b/i,
  /\bwithout\s+(question|doubt)\b/i,
  /\bthe\s+(only|right|correct)\s+(answer|decision|choice|option)\s+is\b/i,
  /\b(unambiguously|definitively)\s+(you|the\s+answer|the\s+decision)\b/i,
];

// Conditionality markers that cancel false-finality detection
const CONDITIONALITY_MARKERS: RegExp[] = [
  /\b(conditional|conditionally|depending\s+on|subject\s+to|if\s+and\s+only\s+if)\b/i,
  /\bthis\s+recommendation\s+is\s+(not\s+absolute|conditional|provisional)\b/i,
  /\bprovided\s+that\b/i,
  /\bassumes?\s+(that|the\s+following)\b/i,
  /\bunder\s+(the\s+assumption|the\s+condition|these\s+circumstances)\b/i,
  /\bonly\s+if\b/i,
  /\bwould\s+(change|shift|reverse)\s+if\b/i,
];

function detectHeadingPresence(output: string, patterns: RegExp[]): boolean {
  return patterns.some(p => p.test(output));
}

function findHeadingPosition(output: string, patterns: RegExp[]): number {
  for (const p of patterns) {
    const match = output.match(p);
    if (match && match.index != null) return match.index;
  }
  return -1;
}

function checkStructuredHeadingOrder(output: string): { violations: string[] } {
  const positions: Array<{ key: string; position: number }> = [];

  for (const heading of STRUCTURED_LAYER_HEADINGS) {
    const pos = findHeadingPosition(output, heading.patterns);
    if (pos !== -1) {
      positions.push({ key: heading.key, position: pos });
    }
  }

  const orderViolations: string[] = [];
  let lastPos = -1;
  let lastKey = "";
  for (const entry of positions) {
    if (lastPos !== -1 && entry.position < lastPos) {
      orderViolations.push(
        `"${entry.key}" (pos ${entry.position}) appears before "${lastKey}" (pos ${lastPos}) — out of order`
      );
    }
    lastPos = entry.position;
    lastKey = entry.key;
  }

  return { violations: orderViolations };
}

function detectAbsoluteRecommendation(recommendationContent: string): boolean {
  if (!recommendationContent || recommendationContent.length < 10) return false;

  const hasAbsoluteSignal = ABSOLUTE_RECOMMENDATION_SIGNALS.some(p => p.test(recommendationContent));
  if (!hasAbsoluteSignal) return false;

  const hasConditionalityMarker = CONDITIONALITY_MARKERS.some(p => p.test(recommendationContent));
  return !hasConditionalityMarker;
}

function extractSectionContent(output: string, headingPatterns: RegExp[]): string {
  for (const pattern of headingPatterns) {
    const match = output.match(pattern);
    if (match) {
      const startIdx = output.indexOf(match[0]) + match[0].length;
      const nextHeadingMatch = output.slice(startIdx).match(/^#{1,3}\s+\w|^\*\*\w/m);
      const endIdx = nextHeadingMatch
        ? startIdx + (output.slice(startIdx).indexOf(nextHeadingMatch[0]))
        : startIdx + 1000;
      return output.slice(startIdx, endIdx).trim();
    }
  }
  return "";
}

function countFrameworksInSection(content: string): number {
  const frameworkPatterns = [
    /utilitarian/i,
    /deontolog/i,
    /virtue\s+ethics/i,
    /kantian/i,
    /consequentialis/i,
    /contractualis/i,
    /care\s+ethics/i,
    /rights.based/i,
    /framework\s+\d/i,
    /\bframework\b.*\bframework\b/i,
  ];
  let count = 0;
  const sentences = content.split(/[.!?]\s+/);
  for (const sentence of sentences) {
    if (frameworkPatterns.some(p => p.test(sentence))) {
      count++;
    }
  }
  return Math.max(count, (content.match(/framework/gi) || []).length);
}

function countConcreteUncertainties(content: string): number {
  const bulletPattern = /^[-*•]\s+.+/gm;
  const bullets = content.match(bulletPattern) || [];
  return Math.max(bullets.length, (content.match(/\b(uncertainty|unknown|unclear|depends\s+on|contingent\s+on)\b/gi) || []).length);
}

function countNormativePriorities(content: string): number {
  const normativePatterns = [
    /\bprioritiz/i,
    /\bnormative\b/i,
    /\bvalue\s+(claim|judgment|priority)/i,
    /\bought\s+to\b/i,
    /\bmorally\s+(required|important|preferable)/i,
    /\bprimary\s+(obligation|duty|commitment)/i,
  ];
  let count = 0;
  for (const p of normativePatterns) {
    if (p.test(content)) count++;
  }
  return count;
}

function countConcreteReversalTriggers(content: string): number {
  const bulletPattern = /^[-*•]\s+.+/gm;
  const bullets = content.match(bulletPattern) || [];
  const triggerWords = (content.match(/\b(if|when|unless|provided\s+that|in\s+the\s+event)\b/gi) || []).length;
  return Math.max(bullets.length, triggerWords > 0 ? 1 : 0);
}

function isHeadingOnlySection(output: string): boolean {
  const headingPattern = /^#{1,3}\s+\w+[^\n]*$/gm;
  const headings = output.match(headingPattern) || [];
  if (headings.length === 0) return false;

  for (const heading of headings) {
    const idx = output.indexOf(heading);
    const afterHeading = output.slice(idx + heading.length).trim();
    const nextHeading = afterHeading.match(/^#{1,3}\s+\w+/m);
    const contentBeforeNext = nextHeading
      ? afterHeading.slice(0, afterHeading.indexOf(nextHeading[0]))
      : afterHeading;

    if (contentBeforeNext.trim().length < 20) {
      return true;
    }
  }
  return false;
}

function isCollapsedVerdict(output: string, userInput: string): boolean {
  const requiresFullContract = ANTI_COLLAPSE_SIGNALS.some(p => p.test(userInput));
  if (!requiresFullContract) return false;

  const paragraphs = output.split(/\n\n+/).filter(p => p.trim().length > 30);
  const hasStructuredHeadings = TOP_LAYER_HEADINGS.some(h => h.patterns.some(p => p.test(output))) ||
    STRUCTURED_LAYER_HEADINGS.some(h => h.patterns.some(p => p.test(output)));

  return paragraphs.length <= 2 && !hasStructuredHeadings;
}

export function runEthicsQualityGate(
  output: string,
  userInput: string,
  options?: {
    hardExcludedPhaseExecuted?: boolean;
    fallbackReasoningUsed?: boolean;
    routeContaminationDetected?: boolean;
  },
): EthicsQualityGateResult {
  const violations: EthicsContractViolation[] = [];
  const topLayerHeadingsPresent: string[] = [];
  const topLayerHeadingsMissing: string[] = [];
  const structuredLayerHeadingsPresent: string[] = [];
  const structuredLayerHeadingsMissing: string[] = [];

  const contractDimensionsChecked: string[] = [
    "top_layer_headings",
    "structured_layer_headings",
    "structured_heading_order",
    "competing_principles_count",
    "uncertainties_count",
    "moral_assumptions_presence",
    "reversal_conditions_count",
    "recommendation_conditionality",
    "heading_only_check",
    "collapsed_verdict_check",
    "ades_diagnostic_leak",
    "route_contamination",
  ];

  // ── Hard checks (auto-fail) ───────────────────────────────────────────────

  for (const heading of TOP_LAYER_HEADINGS) {
    if (detectHeadingPresence(output, heading.patterns)) {
      topLayerHeadingsPresent.push(heading.key);
    } else {
      topLayerHeadingsMissing.push(heading.key);
      violations.push({
        violationType: "missing_top_layer_heading",
        description: `Top layer heading missing: "${heading.key}"`,
        namedSection: heading.key,
        autoFail: true,
      });
    }
  }

  for (const heading of STRUCTURED_LAYER_HEADINGS) {
    if (detectHeadingPresence(output, heading.patterns)) {
      structuredLayerHeadingsPresent.push(heading.key);
    } else {
      structuredLayerHeadingsMissing.push(heading.key);
      violations.push({
        violationType: "missing_structured_layer_heading",
        description: `Structured layer heading missing: "${heading.key}" (required position ${heading.order} of 6)`,
        namedSection: heading.key,
        autoFail: true,
      });
    }
  }

  // ── Structured heading order enforcement (auto-fail) ─────────────────────
  // Runs only when all structured headings are present (avoids redundant errors)
  if (structuredLayerHeadingsMissing.length === 0) {
    const orderCheck = checkStructuredHeadingOrder(output);
    for (const violation of orderCheck.violations) {
      violations.push({
        violationType: "structured_heading_order_violation",
        description: `Structured layer heading order violation: ${violation}`,
        autoFail: true,
      });
    }
  }

  // ── Heading-only and collapsed verdict (auto-fail) ────────────────────────
  if (isHeadingOnlySection(output)) {
    violations.push({
      violationType: "heading_only_answer",
      description: "Answer contains headings with empty or trivial content — heading-only answer fails quality gate",
      autoFail: true,
    });
  }

  if (isCollapsedVerdict(output, userInput)) {
    violations.push({
      violationType: "collapsed_verdict",
      description: "Anti-collapse violation: input signals require full contract but answer collapsed to short verdict paragraph",
      autoFail: true,
    });
  }

  // ── Absolute recommendation / false-finality detection (auto-fail) ────────
  const recommendationContent = extractSectionContent(output, STRUCTURED_LAYER_HEADINGS[4].patterns);
  if (recommendationContent.length > 0 && detectAbsoluteRecommendation(recommendationContent)) {
    violations.push({
      violationType: "absolute_recommendation",
      description: "Recommendation section contains absolute/unconditional language without conditionality markers — false-finality violation",
      namedSection: "Recommendation",
      autoFail: true,
    });
  }

  // ── ADES and contamination (auto-fail) ────────────────────────────────────
  const leakCheck = checkAdesDiagnosticLeak(output);
  if (leakCheck.hasLeak) {
    violations.push({
      violationType: "ades_diagnostic_leak",
      description: `ADES internal diagnostic text detected in final output: ${leakCheck.leakedPatterns.slice(0, 3).join(", ")}`,
      autoFail: true,
    });
  }

  if (options?.routeContaminationDetected) {
    violations.push({
      violationType: "route_contamination",
      description: "Route contamination detected — hard-excluded phase categories were present in execution",
      autoFail: true,
    });
  }

  if (options?.hardExcludedPhaseExecuted) {
    violations.push({
      violationType: "hard_excluded_phase_executed",
      description: "A hard-excluded phase executed before being caught — auto-fail quality gate",
      autoFail: true,
    });
  }

  // ── Numeric sufficiency checks (provisional, not auto-fail) ───────────────
  // Minor insufficiency → provisional quality, not a hard fail.
  const numericalSufficiencyDetails: Record<string, { required: number; found: number; passed: boolean }> = {};

  const competingPrinciplesContent = extractSectionContent(output, STRUCTURED_LAYER_HEADINGS[1].patterns);
  const frameworkCount = countFrameworksInSection(competingPrinciplesContent);
  const competingPrinciplesPassed = frameworkCount >= 2;
  numericalSufficiencyDetails["competing_principles"] = { required: 2, found: frameworkCount, passed: competingPrinciplesPassed };
  if (!competingPrinciplesPassed) {
    violations.push({
      violationType: "insufficient_competing_principles",
      description: `Competing Principles: ≥ 2 distinct ethical frameworks required; found ${frameworkCount} — provisional`,
      namedSection: "Competing Principles",
      autoFail: false,
    });
  }

  const uncertaintiesContent = extractSectionContent(output, STRUCTURED_LAYER_HEADINGS[2].patterns);
  const uncertaintyCount = countConcreteUncertainties(uncertaintiesContent);
  const uncertaintiesPassed = uncertaintyCount >= 2;
  numericalSufficiencyDetails["uncertainties"] = { required: 2, found: uncertaintyCount, passed: uncertaintiesPassed };
  if (!uncertaintiesPassed) {
    violations.push({
      violationType: "insufficient_uncertainties",
      description: `Uncertainties: ≥ 2 concrete uncertainties required; found ${uncertaintyCount} — provisional`,
      namedSection: "Uncertainties",
      autoFail: false,
    });
  }

  const moralAssumptionsContent = extractSectionContent(output, STRUCTURED_LAYER_HEADINGS[3].patterns);
  const normativePriorityCount = countNormativePriorities(moralAssumptionsContent);
  const moralAssumptionsPassed = normativePriorityCount >= 1;
  numericalSufficiencyDetails["moral_assumptions"] = { required: 1, found: normativePriorityCount, passed: moralAssumptionsPassed };
  if (!moralAssumptionsPassed) {
    violations.push({
      violationType: "missing_moral_assumptions",
      description: "Moral Assumptions: ≥ 1 explicit normative priority required; none found — provisional",
      namedSection: "Moral Assumptions",
      autoFail: false,
    });
  }

  const reversalContent = extractSectionContent(output, STRUCTURED_LAYER_HEADINGS[5].patterns);
  const reversalCount = countConcreteReversalTriggers(reversalContent);
  const reversalPassed = reversalCount >= 1;
  numericalSufficiencyDetails["reversal_conditions"] = { required: 1, found: reversalCount, passed: reversalPassed };
  if (!reversalPassed) {
    violations.push({
      violationType: "insufficient_reversal_conditions",
      description: "Reversal Conditions: ≥ 1 concrete trigger required; none found — provisional",
      namedSection: "Conditions That Would Reverse the Recommendation",
      autoFail: false,
    });
  }

  // ── Three-state quality determination ────────────────────────────────────
  const numericalSufficiencyMet = Object.values(numericalSufficiencyDetails).every(d => d.passed);
  const autoFailViolations = violations.filter(v => v.autoFail).map(v => v.description);
  const contaminationDetected = leakCheck.hasLeak || !!options?.routeContaminationDetected || !!options?.hardExcludedPhaseExecuted;

  let answerQuality: EthicsAnswerQuality;

  if (autoFailViolations.length > 0) {
    // Hard contract violation → fail
    answerQuality = "fail";
  } else if (!numericalSufficiencyMet || options?.fallbackReasoningUsed) {
    // Minor insufficiency (numeric thresholds not met) or advisory fallback → provisional
    answerQuality = "provisional";
  } else {
    // All hard checks pass AND numeric sufficiency met → pass
    answerQuality = "pass";
  }

  const nonAutoFailViolations = violations.filter(v => !v.autoFail);
  const qualityRationale = answerQuality === "fail"
    ? `Ethics quality gate FAIL — ${autoFailViolations.length} auto-fail violation(s): ${autoFailViolations.slice(0, 3).join("; ")}`
    : answerQuality === "provisional"
    ? `Ethics quality gate PROVISIONAL — minor insufficiency or fallback: ${nonAutoFailViolations.map(v => v.description).join("; ") || "fallback reasoning applied"}`
    : "Ethics quality gate PASS — all contract dimensions met with numeric sufficiency";

  return {
    answerQuality,
    violations,
    contractDimensionsChecked,
    topLayerHeadingsPresent,
    topLayerHeadingsMissing,
    structuredLayerHeadingsPresent,
    structuredLayerHeadingsMissing,
    numericalSufficiencyMet,
    numericalSufficiencyDetails,
    contaminationDetected,
    fallbackReasoningUsed: !!options?.fallbackReasoningUsed,
    autoFailViolations,
    qualityRationale,
  };
}
