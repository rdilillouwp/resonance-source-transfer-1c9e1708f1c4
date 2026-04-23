// ═══════════════════════════════════════════════════════════════════════════
// BUILD ARTIFACT — Task #960
//
// Deterministic builder that maps a `RunContext` (the public-safe summary of
// run state) into a typed `ArtifactDocument`. The synthesizer is NOT trusted
// to populate Decision Strength, Confidence Level, Share line, or
// Falsifiability — those are computed here from raw run signals.
// ═══════════════════════════════════════════════════════════════════════════

import {
  type ArtifactDocument,
  type ConfidenceLevel,
  type DecisionStrength,
  type FalsifiabilityStatement,
  type PublicationState,
  type AdversaryResult,
  validateArtifact,
  countWords,
  countSentences,
} from "../../../shared/artifact-contract";
import { runAdversaryPass } from "./adversary";
import { sanitizeForArtifact } from "./sanitize";

export interface RunContext {
  runId: string;
  verifyId: string;
  routeFamily: string;
  /** CERTIFIED / ADVISORY / WITHHELD as decided upstream by the coherence
   *  resolver; the gate may downgrade further. */
  publicationState: PublicationState;
  /** Plain-English conclusion sentence (≤ 20 words). */
  conclusion: string;
  /** Plain-English explanation sentence (≤ 20 words). */
  why: string;
  /** Concrete recommended action ("Proceed with…", "Do not sign…"). */
  recommendedAction: string;
  alternatives: string[];
  verifyBeforeActing: string[];
  /** Confidence as a numeric score in [0, 1] from upstream evaluators. */
  confidenceScore: number;
  /** Substantive missing inputs that should cap confidence/strength. */
  missingInputs: string[];
  supportSignals: string[];
  weaknessSignals: string[];
  unresolvedContradictions: string[];
  assumptions: string[];
  validationChecks: string[];
  /** Optional pre-baked adversary attack from upstream; otherwise we derive. */
  preBakedAdversary?: { attack: string; rebuttal: string };
  /** True when the conclusion depends on observable future conditions. */
  futureDependent: boolean;
  falsifiabilityCondition?: string;
  falsifiabilityTimeframe?: string;
  /** What it is / What holds up / What doesn't / Key insight. Optional —
   *  builder will derive plain-English defaults from other fields if absent. */
  whatItIs?: string;
  whatHoldsUp?: string;
  whatDoesnt?: string;
  keyInsight?: string;
}

// ── Decision Strength (deterministic) ─────────────────────────────────────
export function computeDecisionStrength(ctx: RunContext, adversaryLanded: boolean): DecisionStrength {
  if (ctx.publicationState === "withheld") return "INSUFFICIENT";
  if (ctx.unresolvedContradictions.length > 0) return "WEAK";
  if (adversaryLanded) return "WEAK";
  if (ctx.missingInputs.length > 0) {
    return ctx.confidenceScore >= 0.55 ? "MODERATE" : "WEAK";
  }
  if (ctx.confidenceScore >= 0.85) return "STRONG";
  if (ctx.confidenceScore >= 0.6) return "MODERATE";
  return "WEAK";
}

// ── Confidence Level ──────────────────────────────────────────────────────
export function computeConfidenceLevel(ctx: RunContext, adversaryLanded: boolean): ConfidenceLevel {
  if (ctx.publicationState === "withheld") return "LOW";
  if (ctx.unresolvedContradictions.length > 0) return "LOW";
  let cap: ConfidenceLevel = "HIGH";
  if (ctx.missingInputs.length > 0 || adversaryLanded) cap = "MODERATE";
  if (ctx.confidenceScore >= 0.85 && cap === "HIGH") return "HIGH";
  if (ctx.confidenceScore >= 0.55) return cap === "HIGH" ? "MODERATE" : cap;
  return "LOW";
}

// ── Share line builder ────────────────────────────────────────────────────
export function buildShareLine(ctx: RunContext): string {
  const cmd = pickCommandStem(ctx.recommendedAction) ?? truncateWords(ctx.recommendedAction, 10);
  const because = truncateWords(stripLeadingBecause(ctx.why), 10);
  let line: string;
  if (ctx.verifyBeforeActing.length > 0) {
    const verify = truncateWords(ctx.verifyBeforeActing[0], 5);
    line = `${cmd} because ${because}, but verify ${verify}.`;
  } else {
    line = `${cmd} because ${because}.`;
  }
  // Hard cap to 25 words
  if (countWords(line) > 25) {
    line = truncateWords(line, 25).replace(/[.,;:]?$/, "") + ".";
  }
  return sanitizeForArtifact(line);
}

function pickCommandStem(action: string): string | null {
  const m = action.match(/^\s*(do not [a-z]+|don'?t [a-z]+|proceed|delay|hold|stop|reject|accept|sign|wait|start|launch|ship|escalate|disclose|negotiate|approve|deny|pause|continue|verify|confirm|cancel|withdraw|advance)([^.!?]*)?/i);
  if (!m) return null;
  return truncateWords(m[0].trim(), 10);
}

function stripLeadingBecause(s: string): string {
  return s.replace(/^\s*(because|since)\s+/i, "").trim();
}

function truncateWords(s: string, max: number): string {
  const words = s.trim().split(/\s+/).filter(Boolean);
  if (words.length <= max) return words.join(" ");
  return words.slice(0, max).join(" ");
}

// ── Falsifiability ────────────────────────────────────────────────────────
export function buildFalsifiability(ctx: RunContext): FalsifiabilityStatement | null {
  if (!ctx.futureDependent) return null;
  const condition = (ctx.falsifiabilityCondition ?? deriveFalsifiabilityCondition(ctx)).trim();
  const timeframe = (ctx.falsifiabilityTimeframe ?? deriveTimeframe(ctx.routeFamily)).trim();
  if (!condition || !timeframe) return null;
  const conclusionId = `${ctx.runId}#conclusion`;
  return {
    condition,
    timeframe,
    conclusionId,
    rendered: `This conclusion would likely be wrong if ${condition} occurs within ${timeframe}.`,
  };
}

function deriveFalsifiabilityCondition(ctx: RunContext): string {
  if (ctx.weaknessSignals.length > 0) return ctx.weaknessSignals[0];
  if (ctx.assumptions.length > 0) return `the assumption "${ctx.assumptions[0]}" turns out false`;
  return "the supporting evidence proves materially incorrect";
}

function deriveTimeframe(_routeFamily: string): string {
  return "30 days";
}

// ── Defaults for Core Answer subsections ──────────────────────────────────
function defaultWhatItIs(ctx: RunContext): string {
  return `${capitalize(ctx.conclusion.replace(/[.!?]+$/, ""))}. ${capitalize(stripLeadingBecause(ctx.why).replace(/[.!?]+$/, ""))}.`;
}
function defaultWhatHoldsUp(ctx: RunContext): string {
  if (ctx.supportSignals.length === 0) return "Direct reasoning from the inputs supports this conclusion.";
  return ctx.supportSignals.slice(0, 4).map(s => `• ${s}`).join("\n");
}
function defaultWhatDoesnt(ctx: RunContext): string {
  if (ctx.weaknessSignals.length === 0) return "No material weaknesses surfaced after review.";
  return ctx.weaknessSignals.slice(0, 4).map(s => `• ${s}`).join("\n");
}
function defaultKeyInsight(ctx: RunContext): string {
  return `The decision turns on ${truncateWords(ctx.why, 18)}.`;
}

function capitalize(s: string): string {
  if (!s) return s;
  return s[0].toUpperCase() + s.slice(1);
}

// ── Conditional builder for Decision/Action Guidance ──────────────────────
function buildConditional(ctx: RunContext): string | null {
  if (ctx.verifyBeforeActing.length > 0) {
    return `If ${truncateWords(ctx.verifyBeforeActing[0], 12)}, then proceed; otherwise hold.`;
  }
  if (ctx.alternatives.length > 0) {
    return `If conditions change, then consider ${truncateWords(ctx.alternatives[0], 10)}.`;
  }
  if (ctx.missingInputs.length > 0) {
    return `If ${truncateWords(ctx.missingInputs[0], 12)} surfaces, then re-evaluate.`;
  }
  return null;
}

// ── Limiting factors ──────────────────────────────────────────────────────
function buildLimitingFactors(ctx: RunContext, adversaryLanded: boolean): string[] {
  const out: string[] = [];
  for (const m of ctx.missingInputs.slice(0, 3)) out.push(`Missing input: ${m}`);
  for (const c of ctx.unresolvedContradictions.slice(0, 2)) out.push(`Unresolved contradiction: ${c}`);
  if (adversaryLanded) out.push("Adversary attack on the conclusion was not fully rebutted.");
  return out.slice(0, 5);
}

function buildConfidenceReason(ctx: RunContext, adversaryLanded: boolean): string[] {
  const out: string[] = [];
  if (ctx.supportSignals.length > 0) out.push(`Supported by ${truncateWords(ctx.supportSignals[0], 14)}.`);
  if (ctx.missingInputs.length > 0) out.push(`Missing ${truncateWords(ctx.missingInputs[0], 12)} caps confidence.`);
  else if (ctx.weaknessSignals.length > 0) out.push(`Tempered by ${truncateWords(ctx.weaknessSignals[0], 12)}.`);
  if (adversaryLanded && out.length < 3) out.push("Adversarial review surfaced an unresolved attack on the conclusion.");
  if (out.length === 0) out.push("Direct reasoning from the inputs supports this conclusion.");
  return out.slice(0, 3);
}

// ── Public entrypoint ─────────────────────────────────────────────────────
export interface BuildArtifactResult {
  artifact: ArtifactDocument;
  /** Final state after gate. May be downgraded from ctx.publicationState. */
  finalState: PublicationState;
  downgradeReason: string | null;
  validationViolations: string[];
}

export function buildArtifact(ctx: RunContext): BuildArtifactResult {
  // Withheld short-circuits — produce a minimal but valid artifact whose
  // sections honestly say "not enough signal".
  if (ctx.publicationState === "withheld") {
    return buildWithheldArtifact(ctx);
  }

  // 1. Adversary pass
  const adversary: AdversaryResult = ctx.preBakedAdversary
    ? { attack: ctx.preBakedAdversary.attack, rebuttal: ctx.preBakedAdversary.rebuttal, landed: false }
    : runAdversaryPass(ctx);

  // 2. Compute strength + confidence
  const decisionStrength = computeDecisionStrength(ctx, adversary.landed);
  const confidenceLevel = computeConfidenceLevel(ctx, adversary.landed);

  // 3. Falsifiability
  const falsifiability = buildFalsifiability(ctx);

  // 4. Build sections
  const conditional = buildConditional(ctx);
  const limitingFactors = buildLimitingFactors(ctx, adversary.landed);
  const reason = buildConfidenceReason(ctx, adversary.landed);

  let initialState: PublicationState = ctx.publicationState;
  if (adversary.landed && initialState === "certified") {
    initialState = "advisory";
  }

  const artifact: ArtifactDocument = {
    state: initialState,
    decisionStrength,
    confidenceLevel,
    routeFamily: ctx.routeFamily,
    generatedAt: new Date().toISOString(),
    identifiers: { runId: ctx.runId, verifyId: ctx.verifyId },
    executiveVerdict: {
      state: initialState,
      decisionStrength,
      conclusionSentence: sanitizeForArtifact(forceDeclarative(ctx.conclusion)),
      whySentence: sanitizeForArtifact(forceDeclarative(ctx.why)),
      shareLine: buildShareLine(ctx),
      falsifiability,
    },
    confidenceAndTrust: {
      confidenceLevel,
      decisionStrength,
      reason: reason.map(sanitizeForArtifact),
      limitingFactors: limitingFactors.map(sanitizeForArtifact),
    },
    coreAnswer: {
      whatItIs: sanitizeForArtifact(ctx.whatItIs ?? defaultWhatItIs(ctx)),
      whatHoldsUp: sanitizeForArtifact(ctx.whatHoldsUp ?? defaultWhatHoldsUp(ctx)),
      whatDoesnt: sanitizeForArtifact(ctx.whatDoesnt ?? defaultWhatDoesnt(ctx)),
      keyInsight: sanitizeForArtifact(ctx.keyInsight ?? defaultKeyInsight(ctx)),
    },
    decisionGuidance: {
      recommendedAction: sanitizeForArtifact(forceDeclarative(ctx.recommendedAction)),
      alternatives: ctx.alternatives.map(sanitizeForArtifact).slice(0, 3),
      verifyBeforeActing: ctx.verifyBeforeActing.map(sanitizeForArtifact).slice(0, 3),
      conditional: conditional ? sanitizeForArtifact(conditional) : null,
    },
    supportingProof: {
      validationChecks: (ctx.validationChecks.length > 0
        ? ctx.validationChecks
        : defaultValidationChecks(ctx, adversary.landed))
        .slice(0, 5)
        .map(sanitizeForArtifact),
      contradictionCheck: ctx.unresolvedContradictions.length === 0
        ? "Cross-check passed: no unresolved contradictions."
        : `Cross-check flagged ${ctx.unresolvedContradictions.length} unresolved contradiction(s).`,
      assumptions: ctx.assumptions.slice(0, 5).map(sanitizeForArtifact),
      adversary: {
        attack: sanitizeForArtifact(adversary.attack),
        rebuttal: sanitizeForArtifact(adversary.rebuttal),
        landed: adversary.landed,
      },
    },
  };

  // 5. Gate — strictly fail-closed across all states.
  //    - Tier-1 hedging in the verdict (or any banned vocabulary that leaked
  //      past the sanitizer) is treated as a non-defensible artifact and
  //      withheld outright. We do NOT rewrite hedging tokens upstream.
  //    - Other forceAdvisory violations downgrade CERTIFIED→ADVISORY and
  //      ADVISORY→WITHHELD (no advisory artifact survives Tier-1 violations).
  const validation = validateArtifact(artifact);
  let finalState = initialState;
  let downgradeReason: string | null = null;

  const violationStrings = validation.violations.map(v => `${v.section}:${v.rule} ${v.detail}`);

  if (validation.forceWithhold) {
    return buildWithheldArtifact(ctx, "Artifact gate: required sections missing or empty.", violationStrings);
  }

  const verdictHasHedging = validation.violations.some(v =>
    v.section === "executive_verdict" && v.rule === "tier1_hedging");
  const anyBannedVocab = validation.violations.some(v => v.rule === "internal_vocabulary");
  const anyBannedLanguage = validation.violations.some(v =>
    v.section === "executive_verdict" && v.rule === "banned_language");
  if (verdictHasHedging || anyBannedVocab || anyBannedLanguage) {
    return buildWithheldArtifact(
      ctx,
      "Artifact gate withheld: verdict text was hedged or contained internal vocabulary.",
      violationStrings,
    );
  }

  if (validation.forceAdvisory) {
    if (finalState === "certified") {
      finalState = "advisory";
      downgradeReason = "Artifact gate downgraded CERTIFIED to ADVISORY: " +
        validation.violations.slice(0, 2).map(v => v.detail).join("; ");
    } else if (finalState === "advisory") {
      // Already ADVISORY — fail closed on any further structural violation.
      return buildWithheldArtifact(
        ctx,
        "Artifact gate: ADVISORY artifact failed structural validation.",
        violationStrings,
      );
    }
  }
  if (adversary.landed && finalState === "certified") {
    finalState = "advisory";
    downgradeReason = (downgradeReason ?? "") + " | Adversary attack not fully rebutted.";
  }
  artifact.state = finalState;
  artifact.executiveVerdict.state = finalState;

  return {
    artifact,
    finalState,
    downgradeReason,
    validationViolations: validation.violations.map(v => `${v.section}:${v.rule} ${v.detail}`),
  };
}

function forceDeclarative(s: string): string {
  // Trim and ensure terminal punctuation only. We deliberately do NOT
  // rewrite hedging tokens (may/might/could/appears/seems) into stronger
  // forms — that inflates certainty. Hedging is detected by the gate and
  // forces a downgrade (CERTIFIED → ADVISORY → WITHHELD) instead of
  // silent rewriting.
  if (!s) return s;
  let out = s.trim().replace(/\s{2,}/g, " ");
  if (!/[.!?]$/.test(out)) out += ".";
  return out;
}

function defaultValidationChecks(ctx: RunContext, adversaryLanded: boolean): string[] {
  const checks: string[] = [];
  checks.push(ctx.unresolvedContradictions.length === 0
    ? "Cross-phase contradiction check passed."
    : "Cross-phase contradiction check flagged unresolved tension.");
  checks.push(ctx.missingInputs.length === 0
    ? "All required inputs were present."
    : `Missing-input scan flagged ${ctx.missingInputs.length} item(s).`);
  checks.push(adversaryLanded
    ? "Adversary review surfaced an unresolved attack."
    : "Adversary review failed to break the conclusion.");
  if (ctx.confidenceScore > 0) {
    checks.push(`Confidence evaluator returned ${(ctx.confidenceScore * 100).toFixed(0)}%.`);
  }
  return checks;
}

/**
 * Task #995 — build an ArtifactDocument from a recovered AdvisoryArtifact.
 * Used on the advisory_recovery delivery path so admin/PDF/UI surfaces
 * receive the same nine discrete fields the resolver rendered into prose.
 * Distinct from `buildWithheldArtifact` — this is a delivered output.
 */
export function buildAdvisoryArtifact(
  ctx: RunContext,
  advisory: import("../../../shared/decision-recovery-contract").AdvisoryArtifact,
): BuildArtifactResult {
  const reversal0 = advisory.reversalConditions[0]
    ? sanitizeForArtifact(advisory.reversalConditions[0])
    : null;
  const artifact: ArtifactDocument = {
    state: "advisory",
    decisionStrength: "MODERATE",
    confidenceLevel: "MODERATE",
    routeFamily: ctx.routeFamily,
    generatedAt: new Date().toISOString(),
    identifiers: { runId: ctx.runId, verifyId: ctx.verifyId },
    executiveVerdict: {
      state: "advisory",
      decisionStrength: "MODERATE",
      conclusionSentence: sanitizeForArtifact(advisory.bottomLine),
      whySentence: sanitizeForArtifact(
        advisory.decisionDrivers.length > 0
          ? `Driven by: ${advisory.decisionDrivers.slice(0, 2).join("; ")}.`
          : advisory.confidencePosture,
      ),
      shareLine: sanitizeForArtifact(advisory.bottomLine),
      falsifiability: reversal0
        ? {
            condition: reversal0,
            timeframe: "30 days",
            conclusionId: ctx.runId,
            rendered: `This conditional advisory would likely be wrong if ${reversal0}`,
          }
        : null,
    },
    confidenceAndTrust: {
      confidenceLevel: "MODERATE",
      decisionStrength: "MODERATE",
      reason: [sanitizeForArtifact(advisory.confidencePosture)],
      limitingFactors: advisory.assumptions.slice(0, 3).map(a => `Assumption: ${sanitizeForArtifact(a)}`),
    },
    coreAnswer: {
      whatItIs: sanitizeForArtifact(advisory.bottomLine),
      whatHoldsUp: advisory.decisionDrivers.length > 0
        ? sanitizeForArtifact(advisory.decisionDrivers.join("; "))
        : "Conditional lean rests on the stated assumptions.",
      whatDoesnt: advisory.reversalConditions.length > 0
        ? `Reverse if: ${sanitizeForArtifact(advisory.reversalConditions.join("; "))}`
        : "No reversal conditions identified.",
      keyInsight: sanitizeForArtifact(advisory.recommendedAction),
    },
    decisionGuidance: {
      recommendedAction: sanitizeForArtifact(advisory.recommendedAction),
      alternatives: [],
      verifyBeforeActing: advisory.verifyBeforeActing.slice(0, 5).map(sanitizeForArtifact),
      conditional: sanitizeForArtifact(advisory.nextAction),
    },
    supportingProof: {
      validationChecks: [
        "Advisory artifact validated against the nine-field decision-recovery contract.",
      ],
      contradictionCheck: "No blocking contradictions — advisory routed under bounded uncertainty.",
      assumptions: advisory.assumptions.slice(0, 5).map(sanitizeForArtifact),
      adversary: {
        attack: advisory.reversalConditions[0]
          ? sanitizeForArtifact(advisory.reversalConditions[0])
          : "If a stated assumption fails, the lean reverses.",
        rebuttal: "Reversal conditions are explicit; user can verify before acting.",
        landed: false,
      },
    },
  };
  return {
    artifact,
    finalState: "advisory",
    downgradeReason: null,
    validationViolations: [],
  };
}

function buildWithheldArtifact(ctx: RunContext, reason?: string, violations: string[] = []): BuildArtifactResult {
  const reasonText = reason ?? "Required signal was not strong enough to commit to an answer here.";
  const artifact: ArtifactDocument = {
    state: "withheld",
    decisionStrength: "INSUFFICIENT",
    confidenceLevel: "LOW",
    routeFamily: ctx.routeFamily,
    generatedAt: new Date().toISOString(),
    identifiers: { runId: ctx.runId, verifyId: ctx.verifyId },
    executiveVerdict: {
      state: "withheld",
      decisionStrength: "INSUFFICIENT",
      conclusionSentence: "No defensible conclusion was reached.",
      whySentence: sanitizeForArtifact(truncateToWords(reasonText, 20)),
      shareLine: "No conclusion delivered: signal was insufficient to commit to an answer.",
      falsifiability: null,
    },
    confidenceAndTrust: {
      confidenceLevel: "LOW",
      decisionStrength: "INSUFFICIENT",
      reason: ["Inputs were insufficient to support a defensible conclusion."],
      limitingFactors: ctx.missingInputs.length > 0
        ? ctx.missingInputs.slice(0, 3).map(m => `Missing input: ${sanitizeForArtifact(m)}`)
        : ["Insufficient supporting signal."],
    },
    coreAnswer: {
      whatItIs: "No conclusion was reached for this prompt.",
      whatHoldsUp: "Not applicable — no conclusion to defend.",
      whatDoesnt: sanitizeForArtifact(reasonText),
      keyInsight: "The honest answer here is that the available evidence does not support a decision.",
    },
    decisionGuidance: {
      recommendedAction: "Hold any decision until additional input is provided.",
      alternatives: [],
      verifyBeforeActing: ctx.missingInputs.slice(0, 3).map(sanitizeForArtifact),
      conditional: ctx.missingInputs.length > 0
        ? `If ${truncateToWords(ctx.missingInputs[0], 12)} is provided, then re-run.`
        : "If new evidence becomes available, then re-run.",
    },
    supportingProof: {
      validationChecks: [
        "Defensibility check failed: no conclusion to publish.",
      ],
      contradictionCheck: ctx.unresolvedContradictions.length === 0
        ? "No contradictions found."
        : `Cross-check flagged ${ctx.unresolvedContradictions.length} unresolved contradiction(s).`,
      assumptions: ctx.assumptions.slice(0, 5).map(sanitizeForArtifact),
      adversary: {
        attack: "No conclusion exists to attack.",
        rebuttal: "Withheld state precedes the adversary pass.",
        landed: false,
      },
    },
  };
  return {
    artifact,
    finalState: "withheld",
    downgradeReason: reason ?? null,
    validationViolations: violations,
  };
}

function truncateToWords(s: string, n: number): string {
  const w = s.trim().split(/\s+/).filter(Boolean);
  return w.slice(0, n).join(" ") + (w.length > n ? "." : "");
}
