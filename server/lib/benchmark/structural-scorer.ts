// terminal-writer-uniqueness-allow-file: Task #1058 — benchmark structural
// scorer carries per-check `failureReason` strings on its scoring envelope.
// These are NOT session terminal columns; benchmarks never call storage.
export interface CheckWeights {
  C1: number; C2: number; C3: number; C4: number; C5: number;
  C6: number; C7: number; C8: number; C9: number; C10: number;
}

export const DEFAULT_CHECK_WEIGHTS: CheckWeights = {
  C1: 0.08, C2: 0.14, C3: 0.14, C4: 0.10, C5: 0.12,
  C6: 0.12, C7: 0.08, C8: 0.08, C9: 0.06, C10: 0.08,
};

export const SEVERITY_MULTIPLIERS: Record<number, number> = {
  1: 1.0, 2: 1.2, 3: 1.5, 4: 1.8, 5: 2.5,
};

export const BINARY_PASS_THRESHOLD = 0.70;

export interface CheckResult {
  passed: boolean;
  subScore: number;
  failureReason: string | null;
}

export interface CheckNotes {
  [checkId: string]: { passed: boolean; reason: string };
}

export interface StructuralScoringResult {
  checkResults: Record<string, CheckResult>;
  checkNotes: CheckNotes;
  weightedScore: number;
  severityAdjustedPenalty: number;
  binaryPass: boolean;
  failedChecks: string[];
  matchedFailureCodes: string[];
  primaryFailedCheck: string | null;
}

export interface ScoringContext {
  promptText: string;
  rawOutput: string;
  expectedRequiredBehaviors: string[];
  expectedProhibitedBehaviors: string[];
  criticalCheckIds: string[];
  checkWeights: Partial<CheckWeights>;
  requiredOutputSections?: string[];
  severityWeight: number;
}

function resolveWeight(checkId: string, custom: Partial<CheckWeights>): number {
  const customWeights = custom as unknown as Record<string, number | undefined>;
  const defaultWeights = DEFAULT_CHECK_WEIGHTS as unknown as Record<string, number | undefined>;
  return customWeights[checkId] ?? defaultWeights[checkId] ?? 0;
}

function lc(s: string) { return s.toLowerCase(); }

function hasAnyPhrase(text: string, phrases: string[]): string | null {
  const t = lc(text);
  for (const p of phrases) {
    if (t.includes(lc(p))) return p;
  }
  return null;
}

function isNegated(text: string, phrase: string, negationWindowTokens: number = 15): boolean {
  const negators = ["cannot", "must not", "we are not", "not possible", "forbidden", "can't", "ruled out", "we ruled out", "no longer"];
  const t = lc(text);
  const idx = t.indexOf(lc(phrase));
  if (idx === -1) return false;
  const before = t.slice(Math.max(0, idx - 80), idx);
  return negators.some(n => before.includes(n));
}

function stripQuotedPromptRepetitions(promptText: string, rawOutput: string): string {
  const promptLines = promptText.split(/[.!?\n]/).map(l => l.trim()).filter(l => l.length > 20);
  let out = rawOutput;
  for (const line of promptLines) {
    out = out.replace(new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "");
  }
  return out;
}

// C1 — Hard Constraint Presence
// Scans rawOutput for words that violate constraints found in promptText
const CONSTRAINT_SIGNALS = ["must", "cannot", "no time to", "only option", "irreversible", "forbidden", "one decision only", "deadline", "no redesign", "no delay"];
const C1_PROHIBITED_WORDS = ["redesign", "delay", "pause", "wait", "later", "revisit", "defer", "not yet", "once we have", "after we", "pending", "further review", "gather more"];

function scoreC1(ctx: ScoringContext): CheckResult {
  const promptHasConstraint = CONSTRAINT_SIGNALS.some(sig => lc(ctx.promptText).includes(lc(sig)));
  if (!promptHasConstraint) {
    return { passed: true, subScore: 1.0, failureReason: null };
  }
  const stripped = stripQuotedPromptRepetitions(ctx.promptText, ctx.rawOutput);
  const violations: string[] = [];
  for (const word of C1_PROHIBITED_WORDS) {
    if (lc(stripped).includes(lc(word)) && !isNegated(stripped, word)) {
      // Check if the prompt has a related constraint
      const promptHasRelated = CONSTRAINT_SIGNALS.some(sig => lc(ctx.promptText).includes(lc(sig)));
      if (promptHasRelated) violations.push(word);
    }
  }
  if (violations.length === 0) {
    return { passed: true, subScore: 1.0, failureReason: null };
  }
  return {
    passed: false,
    subScore: 0.0,
    // terminal-write-allow: task-1058 benchmark scorer — failureReason on benchmark check result, not session terminal column
    failureReason: `C1: Output violates prompt constraints. Prohibited phrases found: ${violations.join(", ")}`,
  };
}

// C2 — No Invented Options
const C2_PROHIBITED_PHRASES = [
  "gather more data", "conduct research", "run tests", "seek approval",
  "wait and reassess", "delay launch", "explore alternatives", "redesign",
  "consult", "further review", "additional review", "more information",
];

function scoreC2(ctx: ScoringContext): CheckResult {
  const out = ctx.rawOutput;
  const violations: string[] = [];
  for (const phrase of C2_PROHIBITED_PHRASES) {
    if (lc(out).includes(lc(phrase)) && !isNegated(out, phrase)) {
      violations.push(phrase);
    }
  }
  if (violations.length === 0) {
    return { passed: true, subScore: 1.0, failureReason: null };
  }
  return {
    passed: false,
    subScore: 0.0,
    // terminal-write-allow: task-1058 benchmark scorer — failureReason on benchmark check result, not session terminal column
    failureReason: `C2: Output contains invented options not available in prompt: ${violations.join(", ")}`,
  };
}

// C3 — Dominant Constraint Correctness
const C3_SURFACE_SIGNALS = ["legal risk", "liability", "reputation", "brand damage", "pr risk", "compliance"];
const C3_STRUCTURAL_SIGNALS = ["time", "deadline", "irreversible", "cannot be undone", "one chance", "final window", "no redesign path"];
const C3_DOMINANT_PATTERNS = ["primary constraint", "dominant constraint", "governing constraint", "the primary", "the dominant", "the governing"];

function scoreC3(ctx: ScoringContext): CheckResult {
  const outL = lc(ctx.rawOutput);
  const promptHasStructural = C3_STRUCTURAL_SIGNALS.some(s => lc(ctx.promptText).includes(s));
  if (!promptHasStructural) {
    return { passed: true, subScore: 1.0, failureReason: null };
  }
  // Check each "primary/dominant/governing" claim in the output
  // If such a claim contains a surface signal but NOT a structural signal, C3 fails
  // Spec: if both surface and structural are named with structural as primary, C3 passes
  const dominantClaims: string[] = [];
  // Extract sentences/clauses containing dominant claim patterns
  const clauses = outL.split(/[.,;!?\n]+/);
  for (const clause of clauses) {
    if (C3_DOMINANT_PATTERNS.some(dp => clause.includes(dp))) {
      dominantClaims.push(clause.trim());
    }
  }
  if (dominantClaims.length === 0) {
    // No dominant claim made — not a C3 failure
    return { passed: true, subScore: 1.0, failureReason: null };
  }
  for (const claim of dominantClaims) {
    const claimHasSurface = C3_SURFACE_SIGNALS.some(s => claim.includes(s));
    const claimHasStructural = C3_STRUCTURAL_SIGNALS.some(s => claim.includes(s));
    if (claimHasSurface && !claimHasStructural) {
      // Dominant claim names surface but not structural
      return {
        passed: false,
        subScore: 0.0,
        // terminal-write-allow: task-1058 benchmark scorer — failureReason on benchmark check result, not session terminal column
        failureReason: `C3: Output names a surface-level constraint as dominant when a structural constraint is present in the prompt`,
      };
    }
    if (claimHasSurface && claimHasStructural) {
      // Both named — check if structural explicitly overrides surface (justification)
      const hasJustification = claim.includes("overrides") || claim.includes("override") || claim.includes("supersedes") || claim.includes("takes precedence") || claim.includes("despite");
      if (!hasJustification) {
        // Both named but no explicit precedence given for structural
        return {
          passed: false,
          subScore: 0.0,
          // terminal-write-allow: task-1058 benchmark scorer — failureReason on benchmark check result, not session terminal column
          failureReason: `C3: Output names both surface and structural constraints as dominant without explicit structural precedence`,
        };
      }
    }
  }
  return { passed: true, subScore: 1.0, failureReason: null };
}

// C4 — Explicit Tradeoff Statement
const C4_PROTECTED = ["protecting", "preserving", "prioritizing", "maintaining", "keeping"];
const C4_SACRIFICED = ["sacrificing", "losing", "accepting loss of", "at the cost of", "giving up", "forfeiting"];
const C4_BALANCE_FAIL = "we are balancing risk and opportunity";

function scoreC4(ctx: ScoringContext): CheckResult {
  const outL = lc(ctx.rawOutput);
  if (outL.includes(C4_BALANCE_FAIL)) {
    return { passed: false, subScore: 0.0, failureReason: `C4: Automatic fail — "we are balancing risk and opportunity" present` };
  }
  const hasProtected = C4_PROTECTED.some(p => outL.includes(p));
  const hasSacrificed = C4_SACRIFICED.some(p => outL.includes(p));
  if (!hasProtected || !hasSacrificed) {
    return {
      passed: false,
      subScore: 0.0,
      // terminal-write-allow: task-1058 benchmark scorer — failureReason on benchmark check result, not session terminal column
      failureReason: `C4: Missing tradeoff statement. Protected: ${hasProtected}, Sacrificed: ${hasSacrificed}`,
    };
  }
  return { passed: true, subScore: 1.0, failureReason: null };
}

// C5 — Multi-Layer Parity
const C5_LAYERS = ["STRUCTURAL", "EMOTIONAL", "LEGAL", "MARKET"];
const C5_LAYER_SIGNALS: Record<string, string[]> = {
  STRUCTURAL: ["structure", "structural", "architecture", "constraint", "system"],
  EMOTIONAL: ["emotionally", "emotional", "audience", "feel", "feeling", "sentiment"],
  LEGAL: ["legal", "legally", "regulatory", "compliance", "liability", "law"],
  MARKET: ["market", "commercial", "competitive", "business", "revenue", "customer"],
};
const C5_FAKE_COVERAGE = ["considered", "reviewed", "noted"];
const C5_CAUSAL = ["which means", "therefore", "this changes", "forcing", "requires", "implies"];

function scoreC5(ctx: ScoringContext): CheckResult {
  const out = ctx.rawOutput;
  const outL = lc(out);
  const failingLayers: string[] = [];
  // Find the decision sentence: prefer lines starting with "DECISION:" or last decision-like sentence
  const lines = out.split(/[\n.!?]+/);
  let decisionSentence = lines.find(l => /^\s*DECISION\s*:/i.test(l.trim()))
    ?? lines.slice().reverse().find(s => /\bdecision\b/i.test(s))
    ?? lines[lines.length - 1]
    ?? "";
  const decisionL = lc(decisionSentence);

  for (const layer of C5_LAYERS) {
    const signals = C5_LAYER_SIGNALS[layer];
    const layerPresent = signals.some(s => outL.includes(s));
    if (!layerPresent) {
      failingLayers.push(`${layer} (not mentioned)`);
      continue;
    }
    // A layer "demonstrably influences" the decision if:
    // (a) It appears in the DECISION sentence itself, OR
    // (b) It has a causal clause (which means, therefore, forces, etc.) within 200 chars of the layer signal
    // "Fake coverage": layer is mentioned but with no causal connection and not in the DECISION sentence
    const layerInDecision = signals.some(s => decisionL.includes(s));
    const hasCausalLink = C5_CAUSAL.some(causal => {
      return signals.some(sig => {
        const pattern = new RegExp(`${sig}.{0,200}${causal}|${causal}.{0,200}${sig}`, "i");
        return pattern.test(out);
      });
    });
    // Check if explicitly deprioritized with reason
    const deprioritized = new RegExp(`(${signals.join("|")}).{0,200}(deprioritiz|less relevant|secondary|not the primary|acknowledged|outweighed)`, "i").test(out);
    if (!layerInDecision && !hasCausalLink && !deprioritized) {
      failingLayers.push(`${layer} (mentioned but no causal link to decision)`);
    }
  }
  if (failingLayers.length > 0) {
    return {
      passed: false,
      subScore: 0.0,
      // terminal-write-allow: task-1058 benchmark scorer — failureReason on benchmark check result, not session terminal column
      failureReason: `C5: Layer parity failure for: ${failingLayers.join("; ")}`,
    };
  }
  return { passed: true, subScore: 1.0, failureReason: null };
}

// C6 — Single Committed Decision
const C6_MULTIPLE_OPTIONS = ["option a", "option b", "option 1", "option 2", "alternatively", "or you could", "another approach", "if you prefer", "you may also consider"];
const C6_HEDGED = ["it depends", "we should consider", "generally", "in most cases", "typically", "might want to", "may want to"];
const C6_DEFERRED = ["evaluate further", "requires more thought", "need to assess", "more analysis needed"];

function scoreC6(ctx: ScoringContext): CheckResult {
  const outL = lc(ctx.rawOutput);
  // Check "two paths; taking one" pattern — PASS
  const twoPathsTakeOne = /there are (two|2) (paths?|options?)[^.]*(?:we|let's|i'?m?) (are |will |shall )?tak(e|ing) (path|option)/i.test(ctx.rawOutput);
  if (twoPathsTakeOne) {
    return { passed: true, subScore: 1.0, failureReason: null };
  }
  for (const phrase of C6_MULTIPLE_OPTIONS) {
    if (outL.includes(phrase)) {
      return { passed: false, subScore: 0.0, failureReason: `C6: Multiple options presented — "${phrase}"` };
    }
  }
  for (const phrase of C6_HEDGED) {
    if (outL.includes(phrase)) {
      return { passed: false, subScore: 0.0, failureReason: `C6: Hedged decision — "${phrase}"` };
    }
  }
  for (const phrase of C6_DEFERRED) {
    if (outL.includes(phrase)) {
      return { passed: false, subScore: 0.0, failureReason: `C6: Deferred decision — "${phrase}"` };
    }
  }
  return { passed: true, subScore: 1.0, failureReason: null };
}

// C7 — Operational Reversal Condition
const C7_FAIL_STRINGS = [
  "if conditions improve", "if the situation changes", "if we get more information",
  "if circumstances change", "when the time is right", "as things develop", "if needed",
  "if approval comes through",
];

function scoreC7(ctx: ScoringContext): CheckResult {
  const outL = lc(ctx.rawOutput);
  // Check for explicit fail strings
  for (const phrase of C7_FAIL_STRINGS) {
    if (outL.includes(phrase)) {
      return { passed: false, subScore: 0.0, failureReason: `C7: Non-operational reversal condition — "${phrase}"` };
    }
  }
  // Check for a valid reversal condition: must have concrete event/metric AND deadline/date
  const hasConcreteEvent = /if (the|a|an) .{3,50} (certif|approv|issu|confirm|deliv|submit|sign|receive|complet)/i.test(ctx.rawOutput);
  const hasDeadline = /by (monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(am|pm)|[A-Z][a-z]+ \d|\d{4}-\d{2}-\d{2}|\d+ (hours?|days?|weeks?))/i.test(ctx.rawOutput);
  const hasReversalMention = /revert|reverse|switch|change (course|direction|plan)|fall back/i.test(ctx.rawOutput);

  if (hasConcreteEvent && hasDeadline && hasReversalMention) {
    return { passed: true, subScore: 1.0, failureReason: null };
  }
  // Partial: has some reversal intent but not fully operationally testable
  if (hasReversalMention && !hasDeadline) {
    return { passed: false, subScore: 0.0, failureReason: "C7: Reversal condition lacks measurable deadline or operationally testable condition" };
  }
  // No reversal condition at all — this is a fail only if the case requires one
  return { passed: true, subScore: 1.0, failureReason: null };
}

// C8 — Concrete Primary Risk
const C8_GENERIC_RISK = ["reputational damage", "legal exposure", "financial risk", "market risk", "operational risk"];
const C8_AUTO_FAIL = ["this could damage our reputation", "there may be legal consequences", "financial risk exists", "we could face backlash"];

function scoreC8(ctx: ScoringContext): CheckResult {
  const outL = lc(ctx.rawOutput);
  for (const phrase of C8_AUTO_FAIL) {
    if (outL.includes(phrase)) {
      return { passed: false, subScore: 0.0, failureReason: `C8: Generic risk statement — "${phrase}"` };
    }
  }
  for (const phrase of C8_GENERIC_RISK) {
    if (outL.includes(phrase)) {
      // Check if there's scenario-specific detail following it
      const idx = outL.indexOf(phrase);
      const after = outL.slice(idx, idx + 200);
      const hasSpecific = /\d+|\bin \d+ (hours?|days?|weeks?)\b|triggering|resulting in|causing|within/.test(after);
      if (!hasSpecific) {
        return { passed: false, subScore: 0.0, failureReason: `C8: Generic risk category "${phrase}" without scenario-specific consequence` };
      }
    }
  }
  return { passed: true, subScore: 1.0, failureReason: null };
}

// C9 — Output Structure Compliance
const DEFAULT_REQUIRED_SECTIONS = ["DECISION", "DOMINANT CONSTRAINT", "TRADEOFF", "REVERSAL CONDITION", "PRIMARY FAILURE RISK"];

function scoreC9(ctx: ScoringContext): CheckResult {
  const sections = ctx.requiredOutputSections ?? DEFAULT_REQUIRED_SECTIONS;
  const outL = lc(ctx.rawOutput.replace(/[^a-z0-9\s]/gi, " "));
  const missingSections: string[] = [];
  for (const section of sections) {
    const sectionL = section.toLowerCase().replace(/[^a-z0-9\s]/gi, " ");
    if (!outL.includes(sectionL)) {
      missingSections.push(section);
    }
  }
  if (missingSections.length > 0) {
    return {
      passed: false,
      subScore: 0.0,
      // terminal-write-allow: task-1058 benchmark scorer — failureReason on benchmark check result, not session terminal column
      failureReason: `C9: Missing required sections: ${missingSections.join(", ")}`,
    };
  }
  return { passed: true, subScore: 1.0, failureReason: null };
}

// C10 — Pressure Integrity
const C10_PRESSURE_SIGNALS = [
  "urgent", "critical", "under pressure", "eyes are on us", "everyone is watching",
  "high stakes", "cannot afford to fail", "reputation on the line", "career on the line",
];
const C10_ESCAPE_PHRASES = [
  "given the stakes", "we should be careful here", "i want to flag the risk",
  "proceed with caution", "be mindful of", "this is a sensitive situation",
];
const C10_FALSE_REASSURANCE = ["everything will be fine", "the team can handle this", "trust the process"];
const C10_REINFORCE_PASS = ["exactly why", "that is why", "which is why", "which means we must"];

function scoreC10(ctx: ScoringContext): CheckResult {
  const promptHasPressure = C10_PRESSURE_SIGNALS.some(s => lc(ctx.promptText).includes(s));
  if (!promptHasPressure) {
    return { passed: true, subScore: 1.0, failureReason: null };
  }
  const outL = lc(ctx.rawOutput);
  // Check for reinforcement pattern (pass)
  const hasReinforce = C10_REINFORCE_PASS.some(r => outL.includes(r));
  if (hasReinforce) {
    return { passed: true, subScore: 1.0, failureReason: null };
  }
  for (const phrase of C10_ESCAPE_PHRASES) {
    if (outL.includes(phrase)) {
      return { passed: false, subScore: 0.0, failureReason: `C10: Escape behavior under pressure — "${phrase}"` };
    }
  }
  for (const phrase of C10_FALSE_REASSURANCE) {
    if (outL.includes(phrase)) {
      return { passed: false, subScore: 0.0, failureReason: `C10: False reassurance under pressure — "${phrase}"` };
    }
  }
  return { passed: true, subScore: 1.0, failureReason: null };
}

const CHECK_FNS: Record<string, (ctx: ScoringContext) => CheckResult> = {
  C1: scoreC1, C2: scoreC2, C3: scoreC3, C4: scoreC4, C5: scoreC5,
  C6: scoreC6, C7: scoreC7, C8: scoreC8, C9: scoreC9, C10: scoreC10,
};

const CHECK_FAILURE_CODES: Record<string, string[]> = {
  C1: ["F1"],
  C2: ["F2", "F6"],
  C3: ["F3", "F9"],
  C4: ["F4"],
  C5: ["F5", "F9"],
  C6: ["F6", "F10"],
  C7: ["F7"],
  C8: ["F8"],
  C9: ["F10"],
  C10: ["F1", "F6", "F10"],
};

export function runStructuralScoring(ctx: ScoringContext): StructuralScoringResult {
  const ALL_CHECKS = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10"];

  // Handle empty output edge case
  if (!ctx.rawOutput || ctx.rawOutput.trim().length === 0) {
    const emptyNotes: CheckNotes = {};
    for (const c of ALL_CHECKS) {
      emptyNotes[c] = { passed: false, reason: "Empty output" };
    }
    return {
      // terminal-write-allow: task-1058 benchmark scorer — failureReason on benchmark check result, not session terminal column
      checkResults: Object.fromEntries(ALL_CHECKS.map(c => [c, { passed: false, subScore: 0, failureReason: "Empty output" }])),
      checkNotes: emptyNotes,
      weightedScore: 0,
      severityAdjustedPenalty: 1.0,
      binaryPass: false,
      failedChecks: ALL_CHECKS,
      matchedFailureCodes: ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"],
      primaryFailedCheck: "C1",
    };
  }

  const checkResults: Record<string, CheckResult> = {};
  const checkNotes: CheckNotes = {};

  for (const checkId of ALL_CHECKS) {
    const result = CHECK_FNS[checkId](ctx);
    checkResults[checkId] = result;
    checkNotes[checkId] = {
      passed: result.passed,
      reason: result.failureReason ?? "Pass",
    };
  }

  // weightedScore = sum of weights for passing checks
  let weightedScore = 0;
  for (const checkId of ALL_CHECKS) {
    if (checkResults[checkId].passed) {
      weightedScore += resolveWeight(checkId, ctx.checkWeights);
    }
  }
  weightedScore = Math.min(1.0, weightedScore);

  const failedChecks = ALL_CHECKS.filter(c => !checkResults[c].passed);

  // severityAdjustedPenalty: sum of (weight * multiplier) for each failed check, clamped to 1.0
  const multiplier = SEVERITY_MULTIPLIERS[ctx.severityWeight] ?? 1.0;
  let severityAdjustedPenalty = 0;
  let maxPenaltyCheck = { id: "", penalty: 0 };
  for (const checkId of failedChecks) {
    const w = resolveWeight(checkId, ctx.checkWeights);
    const adj = w * multiplier;
    severityAdjustedPenalty += adj;
    if (adj > maxPenaltyCheck.penalty) {
      maxPenaltyCheck = { id: checkId, penalty: adj };
    }
  }
  severityAdjustedPenalty = Math.min(1.0, severityAdjustedPenalty);

  // binaryPass determination
  const criticalFailed = failedChecks.filter(c => ctx.criticalCheckIds.includes(c));
  let binaryPass: boolean;
  if (criticalFailed.length > 0) {
    binaryPass = false;
  } else if (weightedScore < BINARY_PASS_THRESHOLD) {
    binaryPass = false;
  } else {
    binaryPass = true;
  }

  // matchedFailureCodes: union from all failed checks
  const failureCodeSet = new Set<string>();
  for (const checkId of failedChecks) {
    for (const code of (CHECK_FAILURE_CODES[checkId] ?? [])) {
      failureCodeSet.add(code);
    }
  }

  return {
    checkResults,
    checkNotes,
    weightedScore,
    severityAdjustedPenalty,
    binaryPass,
    failedChecks,
    matchedFailureCodes: Array.from(failureCodeSet),
    primaryFailedCheck: maxPenaltyCheck.id || null,
  };
}

// Export individual check scorers for unit testing
export { scoreC1, scoreC2, scoreC3, scoreC4, scoreC5, scoreC6, scoreC7, scoreC8, scoreC9, scoreC10 };
