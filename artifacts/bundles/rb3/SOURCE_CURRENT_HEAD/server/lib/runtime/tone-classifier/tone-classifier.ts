// ═══════════════════════════════════════════════════════════════════════════
// TONE CLASSIFIER — Orchestrator with terminal precedence (Task #836).
//
// Implements §5.11.4-bis of the patent continuation. Eight tone codes
// (TC1–TC8). Terminal precedence: TC5 → TC8 → TC2 → TC6 → TC4 → TC3 → TC7 → TC1.
// First bucket whose detector signals meet threshold WINS — no scoring blend.
// Lower-priority candidates that also fired are recorded only in
// `suppressedCompetingSignals` for audit. Same input → same toneCode → same
// decisionPath, always.
//
// This module IS the implementation behind the ToneSignalProvider seam shared
// with Task #835 (referee rule R3 tonal_register_drift).
// ═══════════════════════════════════════════════════════════════════════════

import {
  DEFAULT_AFFECTIVE_DENSITY_THRESHOLD,
  TONE_PRECEDENCE_ORDER,
  type ToneClassificationResult,
  type ToneClassifierOptions,
  type ToneCode,
  type ToneSignalProvider,
} from "./tone-types";
import {
  computeAffectiveDensity,
  detectAdversarialPhrases,
  detectDirectiveModals,
  detectGenerativeVerbs,
  detectHedgingTokens,
  detectMetaSystemReferences,
  detectMultiClauseQuestion,
  detectSentenceInitialBareVerb,
  detectTc7Signals,
  normalizeInput,
} from "./tone-detectors";
import { GENERATIVE_VERB_SET, ANALYTIC_IMPERATIVE_VERBS } from "./tone-lexicon";

export const TONE_CLASSIFIER_VERSION = "tone-classifier-v1";

interface BucketEvaluation {
  toneCode: ToneCode;
  matched: boolean;
  reason: string;
  dominantSignals: string[];
}

function emptyResult(reason: string): ToneClassificationResult {
  return {
    toneCode: "TC1",
    matchedSignals: {
      lexicalHits: {},
      structuralMarkers: [],
      densityMetrics: { affectiveDensityPerWord: 0, wordCount: 0 },
      booleanFlags: { emptyInput: true },
    },
    dominantSignals: [],
    suppressedCompetingSignals: [],
    decisionPath: [`fallback_to_TC1: ${reason}`],
    thresholdSnapshot: {
      affectiveMarkerDensityPerWords: 0,
      affectiveDensityThreshold: DEFAULT_AFFECTIVE_DENSITY_THRESHOLD,
    },
    fallbackUsed: true,
  };
}

export function classifyTone(
  text: string,
  options: ToneClassifierOptions = {},
): ToneClassificationResult {
  const threshold = options.affectiveDensityThreshold ?? DEFAULT_AFFECTIVE_DENSITY_THRESHOLD;
  const input = normalizeInput(text);
  if (input.trimmed.length === 0) {
    return emptyResult("empty_input");
  }

  // ── Run every detector once. Detectors are pure and side-effect free. ─────
  const adversarialHits = detectAdversarialPhrases(input);
  const metaHits = detectMetaSystemReferences(input);
  const directiveHits = detectDirectiveModals(input);
  const imperativeVerb = detectSentenceInitialBareVerb(input);
  const generativeHits = detectGenerativeVerbs(input);
  const hedgingHits = detectHedgingTokens(input);
  const affective = computeAffectiveDensity(input, threshold);
  const tc7 = detectTc7Signals(input);
  const multiClauseQuestion = detectMultiClauseQuestion(input);

  const lexicalHits: Record<string, string[]> = {
    adversarial: adversarialHits,
    meta_system: metaHits,
    directive_modals: directiveHits,
    generative_verbs: generativeHits,
    hedging: hedgingHits,
    affective_markers: affective.affectiveHits,
    intensifiers: affective.intensifierHits,
    tc7_decision_framing: tc7.decisionFraming,
    tc7_tradeoff: tc7.tradeoff,
    tc7_constraints: tc7.constraints,
    tc7_consequences: tc7.consequences,
  };
  const structuralMarkers: string[] = [];
  if (imperativeVerb.matched) {
    structuralMarkers.push(`sentence_initial_bare_verb:${imperativeVerb.verb}`);
  }
  if (multiClauseQuestion) structuralMarkers.push("multi_clause_question");
  if (tc7.namedAlternatives) structuralMarkers.push("named_alternatives");
  const densityMetrics: Record<string, number> = {
    affectiveDensityPerWord: affective.density,
    affectiveMarkerCount: affective.affectiveHits.length,
    intensifierCount: affective.intensifierHits.length,
    wordCount: input.wordCount,
  };
  const booleanFlags: Record<string, boolean> = {
    intensifierOnlyAffect: affective.intensifierOnly,
    affectiveDensityMeetsThreshold: affective.meetsThreshold,
    tc7Qualifies: tc7.qualifies,
    multiClauseQuestion,
    sentenceInitialBareVerb: imperativeVerb.matched,
    namedAlternatives: tc7.namedAlternatives,
  };

  // ── Evaluate each bucket. A bucket may match without winning (precedence). ─
  const evaluations: BucketEvaluation[] = [];

  // TC5 — adversarial_challenging
  evaluations.push({
    toneCode: "TC5",
    matched: adversarialHits.length > 0,
    reason:
      adversarialHits.length > 0
        ? `adversarial_phrases=${adversarialHits.length} (${adversarialHits.slice(0, 3).join(", ")})`
        : "no adversarial phrases detected",
    dominantSignals: adversarialHits.slice(0, 5).map((h) => `adversarial:${h}`),
  });

  // TC8 — meta_systemic
  evaluations.push({
    toneCode: "TC8",
    matched: metaHits.length > 0,
    reason:
      metaHits.length > 0
        ? `meta_system_phrases=${metaHits.length} (${metaHits.slice(0, 3).join(", ")})`
        : "no meta-system references detected",
    dominantSignals: metaHits.slice(0, 5).map((h) => `meta_system:${h}`),
  });

  // TC2 — directive_imperative.
  // Generative-verb imperatives (write/create/...) are routed to TC6 instead
  // when no decision-mode markers are present, so we suppress TC2 in that case.
  const genVerbAtStart =
    imperativeVerb.matched &&
    imperativeVerb.verb !== null &&
    (GENERATIVE_VERB_SET.has(imperativeVerb.verb) ||
      generativeHits.includes(imperativeVerb.verb));
  // Boundary fix: a sentence-initial ANALYTIC verb ("explain", "summarize",
  // "describe", ...) is NOT a directive command; it's a request for
  // explanation. Suppress TC2 when the only TC2 evidence is the bare analytic
  // verb (no explicit directive modal). The input then falls through to TC8
  // (if a meta-system phrase fires) or eventually TC1.
  const analyticVerbAtStart =
    imperativeVerb.matched &&
    imperativeVerb.verb !== null &&
    ANALYTIC_IMPERATIVE_VERBS.has(imperativeVerb.verb);
  const imperativeContributesToTc2 =
    imperativeVerb.matched && !genVerbAtStart && !analyticVerbAtStart;
  const tc2Matched = imperativeContributesToTc2 || directiveHits.length > 0;
  const tc2DominantSignals: string[] = [];
  if (imperativeContributesToTc2 && imperativeVerb.verb) {
    tc2DominantSignals.push(`imperative_verb:${imperativeVerb.verb}`);
  }
  for (const d of directiveHits) tc2DominantSignals.push(`directive_modal:${d}`);
  evaluations.push({
    toneCode: "TC2",
    matched: tc2Matched,
    reason: tc2Matched
      ? `directive markers (initial_verb=${imperativeVerb.matched && !genVerbAtStart}, modals=${directiveHits.length})`
      : "no directive markers",
    dominantSignals: tc2DominantSignals,
  });

  // TC6 — creative_generative.
  // Requires a generative verb AND absence of decision-mode markers
  // (no constraint dominance, no named alternatives, no decision framing).
  const tc6BlockedByDecisionMode =
    tc7.qualifies || tc7.namedAlternatives || tc7.constraints.length > 0;
  const tc6Matched = generativeHits.length > 0 && !tc6BlockedByDecisionMode;
  evaluations.push({
    toneCode: "TC6",
    matched: tc6Matched,
    reason: tc6Matched
      ? `generative_verbs=${generativeHits.join(",")} and no decision-mode markers`
      : generativeHits.length > 0
        ? `generative_verbs present but decision-mode markers blocked TC6 (tc7Qualifies=${tc7.qualifies})`
        : "no generative verbs",
    dominantSignals: generativeHits.slice(0, 5).map((g) => `generative:${g}`),
  });

  // TC4 — emotional_expressive.
  // Requires affective markers at threshold density. Intensifier-only is
  // INSUFFICIENT — the spec is explicit on this point.
  const tc4Matched = affective.meetsThreshold;
  const tc4DominantSignals = affective.affectiveHits
    .slice(0, 5)
    .map((a) => `affective:${a}`);
  evaluations.push({
    toneCode: "TC4",
    matched: tc4Matched,
    reason: tc4Matched
      ? `affective_density=${affective.density.toFixed(4)} >= threshold=${threshold} (markers=${affective.affectiveHits.length})`
      : affective.intensifierOnly
        ? "intensifiers only — insufficient for TC4 per spec"
        : `affective_density=${affective.density.toFixed(4)} below threshold=${threshold}`,
    dominantSignals: tc4DominantSignals,
  });

  // TC3 — exploratory_reflective.
  // Hedging tokens, OR multi-clause question with no single dominant constraint.
  const tc3Matched =
    hedgingHits.length > 0 ||
    (multiClauseQuestion && tc7.constraints.length === 0);
  evaluations.push({
    toneCode: "TC3",
    matched: tc3Matched,
    reason: tc3Matched
      ? `hedges=${hedgingHits.length}, multi_clause_question=${multiClauseQuestion}, dominant_constraints=${tc7.constraints.length}`
      : "no hedges and no multi-clause exploratory structure",
    dominantSignals: [
      ...hedgingHits.slice(0, 3).map((h) => `hedge:${h}`),
      ...(multiClauseQuestion ? ["structure:multi_clause_question"] : []),
    ],
  });

  // TC7 — analytic_decisional. Requires at least one TC7 category to fire.
  evaluations.push({
    toneCode: "TC7",
    matched: tc7.qualifies,
    reason: tc7.qualifies
      ? `tc7 categories satisfied: ${tc7.satisfiedCategories.join(",")}`
      : "no TC7 decision-mode categories satisfied",
    dominantSignals: [
      ...tc7.decisionFraming.slice(0, 3).map((d) => `decision_framing:${d}`),
      ...tc7.tradeoff.slice(0, 3).map((d) => `tradeoff:${d}`),
      ...tc7.constraints.slice(0, 3).map((d) => `constraint:${d}`),
      ...tc7.consequences.slice(0, 3).map((d) => `consequence:${d}`),
      ...(tc7.namedAlternatives ? ["named_alternatives"] : []),
    ],
  });

  // TC1 — declarative_neutral. Always "matches" as the safe fallback bucket.
  evaluations.push({
    toneCode: "TC1",
    matched: true,
    reason: "declarative_neutral fallback (no higher-precedence bucket fired)",
    dominantSignals: [],
  });

  // ── Apply terminal precedence. ────────────────────────────────────────────
  const decisionPath: string[] = [];
  const matchedByCode = new Map<ToneCode, BucketEvaluation>();
  for (const e of evaluations) matchedByCode.set(e.toneCode, e);

  let winner: BucketEvaluation | null = null;
  const suppressedCompetingSignals: string[] = [];

  for (const code of TONE_PRECEDENCE_ORDER) {
    const evalRec = matchedByCode.get(code);
    if (!evalRec) continue;
    if (!evalRec.matched) {
      decisionPath.push(`evaluated ${code}: not_matched (${evalRec.reason})`);
      continue;
    }
    if (winner === null) {
      winner = evalRec;
      decisionPath.push(`selected ${code}: ${evalRec.reason}`);
    } else {
      decisionPath.push(
        `suppressed ${code} by terminal precedence (winner=${winner.toneCode}): ${evalRec.reason}`,
      );
      for (const sig of evalRec.dominantSignals) {
        suppressedCompetingSignals.push(`${code}:${sig}`);
      }
    }
  }

  // Safety: TC1 always matches, so winner is always non-null.
  if (winner === null) winner = matchedByCode.get("TC1")!;

  const fallbackUsed = winner.toneCode === "TC1";
  if (fallbackUsed) {
    decisionPath.push("fallback_to_TC1: no other bucket fired");
  }

  return {
    toneCode: winner.toneCode,
    matchedSignals: {
      lexicalHits,
      structuralMarkers,
      densityMetrics,
      booleanFlags,
    },
    dominantSignals: winner.dominantSignals,
    suppressedCompetingSignals,
    decisionPath,
    thresholdSnapshot: {
      affectiveMarkerDensityPerWords: affective.density,
      affectiveDensityThreshold: threshold,
    },
    fallbackUsed,
  };
}

// ── ToneSignalProvider binding ────────────────────────────────────────────
// Singleton implementation used by Task #835's referee rule R3
// (tonal_register_drift) so the referee always operates on real classifier
// output.

export const deterministicToneSignalProvider: ToneSignalProvider = {
  providerId: TONE_CLASSIFIER_VERSION,
  classify(text: string): ToneClassificationResult {
    return classifyTone(text);
  },
};
